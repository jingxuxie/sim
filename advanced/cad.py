"""Optional STEP import. Face boundaries are retained for machined normals."""
import numpy as np
from functools import lru_cache

@lru_cache(maxsize=64)
def triangles(path):
    from OCP.STEPControl import STEPControl_Reader
    from OCP.IFSelect import IFSelect_RetDone
    from OCP.TopExp import TopExp_Explorer
    from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED
    from OCP.TopoDS import TopoDS
    from OCP.BRepMesh import BRepMesh_IncrementalMesh
    from OCP.BRep import BRep_Tool
    from OCP.TopLoc import TopLoc_Location
    reader=STEPControl_Reader()
    if reader.ReadFile(str(path)) != IFSelect_RetDone:
        raise ValueError('Cannot open STEP file: '+str(path))
    reader.SetSystemLengthUnit(1.)
    reader.TransferRoots()
    geom=reader.OneShape()
    BRepMesh_IncrementalMesh(geom,.025,False,.24,False).Perform()
    verts,faces=[],[]
    e=TopExp_Explorer(geom,TopAbs_FACE)
    while e.More():
        f=TopoDS.Face(e.Current())
        loc=TopLoc_Location()
        tri=BRep_Tool.Triangulation_s(f,loc)
        if tri:
            off=len(verts)-1
            verts.extend(tri.Node(i).Transformed(loc.Transformation()).Coord()
                         for i in range(1,tri.NbNodes()+1))
            winding=-1 if f.Orientation()==TopAbs_REVERSED else 1
            faces.extend(tuple(i+off for i in tri.Triangle(n).Get()[::winding])
                         for n in range(1,tri.NbTriangles()+1))
        e.Next()
    return np.array(verts), np.array(faces,dtype=int)
